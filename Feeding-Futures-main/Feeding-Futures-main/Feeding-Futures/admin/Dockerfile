FROM node:24.12.0-bookworm-slim AS build
WORKDIR /app
COPY admin/package.json admin/package-lock.json ./
RUN npm ci
COPY admin/ ./
COPY nginx/frontend.conf /etc/nginx/frontend.conf
ARG VITE_API_URL=
ARG VITE_API_START=http://localhost:8080
ENV VITE_API_URL=$VITE_API_URL \
    VITE_API_START=$VITE_API_START
RUN npm run build

FROM nginx/nginx-unprivileged:1.31.9-alpine AS runtime
COPY /etc/nginx/frontend.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/"]
