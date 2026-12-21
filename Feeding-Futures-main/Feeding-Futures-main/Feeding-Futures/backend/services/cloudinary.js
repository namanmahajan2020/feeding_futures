import { v2 as cloudinary } from "cloudinary";

let configured = false;
function getCloudinary() {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    const error = new Error("Image uploads are not configured on the server");
    error.status = 503;
    throw error;
  }
  if (!configured) {
    cloudinary.config({ cloud_name: CLOUDINARY_CLOUD_NAME, api_key: CLOUDINARY_API_KEY, api_secret: CLOUDINARY_API_SECRET, secure: true });
    configured = true;
  }
  return cloudinary;
}

export function uploadImage(buffer, folder) {
  const client = getCloudinary();
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({ folder, resource_type: "image", format: "webp", transformation: [{ width: 1600, height: 1600, crop: "limit" }, { quality: "auto", fetch_format: "auto" }] }, (error, result) => {
      if (error) {
        const failure = new Error("Image service could not process this upload");
        failure.status = 502;
        failure.publicMessage = "Image service could not process this upload";
        failure.cause = error;
        return reject(failure);
      }
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

export async function deleteImage(publicId) {
  if (!publicId) return;
  const result = await getCloudinary().uploader.destroy(publicId, { resource_type: "image", invalidate: true });
  if (result.result !== "ok" && result.result !== "not found") throw new Error("Cloudinary asset cleanup failed");
}

export async function replaceImage({ buffer, folder, previousPublicId, update }) {
  return createImageReplacement({ upload: uploadImage, remove: deleteImage })({ buffer, folder, previousPublicId, update });
}

export function createImageReplacement({ upload, remove }) {
  return async ({ buffer, folder, previousPublicId, update }) => {
    const uploaded = await upload(buffer, folder);
    let updated;
    try {
      updated = await update(uploaded);
      if (!updated) {
        const conflict = new Error("The image changed during upload. Please retry.");
        conflict.status = 409;
        conflict.publicMessage = conflict.message;
        throw conflict;
      }
    } catch (error) {
      await remove(uploaded.publicId).catch(() => {});
      throw error;
    }
    if (previousPublicId && previousPublicId !== uploaded.publicId) await remove(previousPublicId).catch(() => {});
    return { uploaded, updated };
  };
}
