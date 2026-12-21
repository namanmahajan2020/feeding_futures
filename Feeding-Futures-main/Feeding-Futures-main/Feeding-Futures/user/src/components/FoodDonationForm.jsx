import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { API_BASE_URL } from "../config/api.js";
import { useNavigate } from 'react-router-dom';
import { toast, ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
const FoodDonationForm = () => {
    const navigate = useNavigate();
    const submissionKey = useRef(null);
    const [userEmail, setUserEmail] = useState(localStorage.getItem("email"));
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [image, setImage] = useState(null);
    const [imageProgress, setImageProgress] = useState(0);
    const imagePreview = React.useMemo(() => image ? URL.createObjectURL(image) : "", [image]);
    useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);

    // Listen to changes in the localStorage for the userEmail
    useEffect(() => {
        const handleStorageChange = () => {
            setUserEmail(localStorage.getItem("email"));
        };

        // Event listener to track localStorage changes
        window.addEventListener('storage', handleStorageChange);

        // Cleanup on component unmount
        return () => {
            window.removeEventListener('storage', handleStorageChange);
        };
    }, []);
    useEffect(() => {
        if (!userEmail) {
            toast.error("You must be logged in to donate food.");
            navigate("/signup"); // Redirect to signup page if not logged in
        }
    }, [userEmail, navigate]);

    const [formData, setFormData] = useState({
        foodname: '',
        meal: 'veg',
        category: 'cooked-food',
        quantity: '',
        phoneno: '',
        district: 'chennai',
        address: '',
        name: '',
        email: userEmail || "",
    });
    const handleChange = (e) => {
        const { name, value } = e.target;
        submissionKey.current = null;
        setFormData((prevData) => ({
            ...prevData,
            [name]: value,
        }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isSubmitting) return;
        setIsSubmitting(true);

        try {
            if (!submissionKey.current) submissionKey.current = crypto.randomUUID();
            const response = await fetch(`${API_BASE_URL}/api/food-donation`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${sessionStorage.getItem("authToken") || ""}`,
                    "Idempotency-Key": submissionKey.current,
                },
                body: JSON.stringify(formData)
            });

            const data = await response.json();
            if (response.ok) {
                if (image && data.donation?._id) {
                    const imageBody = new FormData(); imageBody.append("image", image);
                    try {
                        await axios.put(`${API_BASE_URL}/api/food-donation/${data.donation._id}/image`, imageBody, {
                            headers: { Authorization: `Bearer ${sessionStorage.getItem("authToken") || ""}` },
                            onUploadProgress: (event) => setImageProgress(event.total ? Math.round(event.loaded / event.total * 100) : 0),
                        });
                    } catch { toast.error("Donation saved, but its image could not be uploaded. You can retry from your profile."); }
                }
                submissionKey.current = null;
                toast.success("Donation submitted successfully!");
                setFormData({
                    foodname: '',
                    meal: 'veg',
                    category: 'cooked-food',
                    quantity: '',
                    phoneno: '',
                    district: 'madurai',
                    address: '',
                    name: '',
                    email: userEmail,
                });
                setImage(null);
                setTimeout(() => {
                    navigate("/"); // 👈 Redirect to home page after 5 seconds
                }, 2000); // 5000ms = 5 seconds // 👈 Redirect to home page
            }
            else {
                toast.error(data.message || data.error || "The donation could not be submitted. Please review the form and try again.");
            }
        } catch (error) {
            console.error("Submission error:", error);
            toast.error(error.name === "TypeError"
                ? "Unable to connect to the server. Your donation was not submitted. Please try again."
                : "The donation could not be submitted. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };


    return (
        <div>
            <ToastContainer />
            <div className="bg-gradient-to-b from-green-50 to-white min-h-screen flex items-center justify-center py-8">
                <div className="bg-gradient-to-b from-white to-green-100 mt-10 p-8 rounded-lg shadow-lg w-full max-w-2xl">
                    <h1 className="text-3xl font-bold text-center text-black mb-6">
                        Feeding <span className="text-[#06C167]">Futures</span>
                    </h1>
                    <form onSubmit={handleSubmit}>
                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="foodname">
                                Food Name:
                            </label>
                            <input
                                type="text"
                                id="foodname"
                                name="foodname"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                value={formData.foodname}
                                onChange={handleChange}
                                required
                            />
                        </div>

                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2">Meal type:</label>
                            <div className="flex items-center">
                                <input
                                    type="radio"
                                    id="veg"
                                    name="meal"
                                    value="veg"
                                    checked={formData.meal === 'veg'}
                                    onChange={handleChange}
                                    className="mr-2"
                                />
                                <label htmlFor="veg" className="mr-6">Veg</label>

                                <input
                                    type="radio"
                                    id="Non-veg"
                                    name="meal"
                                    value="Non-veg"
                                    checked={formData.meal === 'Non-veg'}
                                    onChange={handleChange}
                                    className="mr-2"
                                />
                                <label htmlFor="Non-veg">Non-veg</label>
                            </div>
                        </div>

                        <div className="mb-9 mt-9">
                            <label className="block text-lg font-medium text-black mb-2">Select the Category:</label>
                            <div className="flex justify-around">
                                <label htmlFor="raw-food">
                                    <input
                                        type="radio"
                                        id="raw-food"
                                        name="category"
                                        value="raw-food"
                                        checked={formData.category === 'raw-food'}
                                        onChange={handleChange}
                                        className="hidden"
                                    />
                                    <img
                                        src="https://res.cloudinary.com/df0gezzy9/image/upload/c_limit,h_1600,w_1600/f_auto,q_auto/v1/feeding-futures/user/img/raw-food?_a=BAMASyJv0"
                                        loading="lazy"
                                        decoding="async"
                                        alt="raw-food"
                                        className={`w-40 cursor-pointer hover:scale-105  ${formData.category === 'raw-food' ? 'border-2 border-green-600 rounded-md' : ''}`}
                                    />
                                </label>

                                <label htmlFor="cooked-food">
                                    <input
                                        type="radio"
                                        id="cooked-food"
                                        name="category"
                                        value="cooked-food"
                                        checked={formData.category === 'cooked-food'}
                                        onChange={handleChange}
                                        className="hidden"
                                    />
                                    <img
                                        src="https://res.cloudinary.com/df0gezzy9/image/upload/c_limit,h_1600,w_1600/f_auto,q_auto/v1/feeding-futures/user/img/cooked-food?_a=BAMASyJv0"
                                        loading="lazy"
                                        decoding="async"
                                        alt="cooked-food"
                                        className={`w-40 cursor-pointer hover:scale-105  ${formData.category === 'cooked-food' ? 'border-2 border-green-600 rounded-md' : ''}`}
                                    />
                                </label>

                                <label htmlFor="packed-food">
                                    <input
                                        type="radio"
                                        id="packed-food"
                                        name="category"
                                        value="packed-food"
                                        checked={formData.category === 'packed-food'}
                                        onChange={handleChange}
                                        className="hidden"
                                    />
                                    <img
                                        src="https://res.cloudinary.com/df0gezzy9/image/upload/c_limit,h_1600,w_1600/f_auto,q_auto/v1/feeding-futures/user/img/packed-food?_a=BAMASyJv0"
                                        loading="lazy"
                                        decoding="async"
                                        alt="packed-food"
                                        className={`w-40 cursor-pointer hover:scale-105 ${formData.category === 'packed-food' ? 'border-2 border-green-600 rounded-md' : ''}`}
                                    />
                                </label>
                            </div>
                        </div>

                        <div className="mb-12">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="quantity">
                                Quantity (number of persons / kg):
                            </label>
                            <input
                                type="text"
                                id="quantity"
                                name="quantity"
                                maxLength="5"
                                pattern="^[0-9]{1,5}$"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                value={formData.quantity}
                                onChange={handleChange}
                                required
                            />
                        </div>

                        <div className="mb-6">
                            <label htmlFor="donation-image" className="mb-2 block text-lg font-medium text-black">Donation photo (JPEG, PNG or WebP, up to 5 MB):</label>
                            <input id="donation-image" type="file" accept="image/jpeg,image/png,image/webp" disabled={isSubmitting} onChange={(event) => setImage(event.target.files?.[0] || null)} className="w-full rounded-md border border-green-500 bg-gray-50 p-3" />
                            {imagePreview && <div className="mt-3 flex items-start gap-3"><img src={imagePreview} alt="Donation preview" width="320" height="200" decoding="async" className="max-h-52 w-auto rounded-lg object-cover" /><button type="button" disabled={isSubmitting} onClick={() => setImage(null)} className="rounded border border-rose-300 px-3 py-2 text-sm text-rose-700">Remove photo</button></div>}
                            {isSubmitting && image && <p className="mt-1 text-sm text-emerald-700">Submitting donation and image {imageProgress ? `${imageProgress}%` : "…"}</p>}
                        </div>

                        <p className="text-center text-2xl text-gray-700 font-semibold mb-1">Contact Details</p>

                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="name">
                                Name:
                            </label>
                            <input
                                type="text"
                                id="name"
                                name="name"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                value={formData.name}
                                onChange={handleChange}
                                required
                            />
                        </div>

                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="phoneno">
                                Phone No:
                            </label>
                            <input
                                type="text"
                                id="phoneno"
                                name="phoneno"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                maxLength="10"
                                pattern="[0-9]{10}"
                                value={formData.phoneno}
                                onChange={handleChange}
                                required
                            />
                        </div>

                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="district">
                                District:
                            </label>
                            <select
                                id="district"
                                name="district"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                value={formData.district}
                                onChange={handleChange}
                            >
                                <option value="madurai">Madurai</option>
                                <option value="chennai">Chennai</option>
                                <option value="coimbatore">Coimbatore</option>
                                {/* Add other districts here */}
                            </select>
                        </div>

                        <div className="mb-4">
                            <label className="block text-lg font-medium text-black mb-2" htmlFor="address">
                                Address:
                            </label>
                            <input
                                type="text"
                                id="address"
                                name="address"
                                className="w-full p-3 bg-gray-50 border border-green-500 focus:outline-none focus:ring-1 focus:ring-green-600 rounded-md"
                                value={formData.address}
                                onChange={handleChange}
                                required
                            />
                        </div>

                        <div className="mb-4 mt-10 flex justify-center">
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                aria-busy={isSubmitting}
                                className={`w-3/5 p-3 rounded-md text-lg transition ${
                                    isSubmitting
                                        ? "cursor-not-allowed bg-green-400 text-white opacity-80"
                                        : "bg-green-600 text-white hover:scale-105 hover:bg-green-700"
                                }`}
                            >
                                {isSubmitting ? (
                                    <span className="inline-flex items-center gap-2">
                                        <svg
                                            className="h-5 w-5 animate-spin"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            xmlns="http://www.w3.org/2000/svg"
                                        >
                                            <circle
                                                cx="12"
                                                cy="12"
                                                r="9"
                                                stroke="currentColor"
                                                strokeOpacity="0.25"
                                                strokeWidth="3"
                                            />
                                            <path
                                                d="M21 12a9 9 0 0 0-9-9"
                                                stroke="currentColor"
                                                strokeWidth="3"
                                                strokeLinecap="round"
                                            />
                                        </svg>
                                        Submitting...
                                    </span>
                                ) : (
                                    "Submit"
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default FoodDonationForm;
