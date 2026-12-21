FROM nginx/nginx-unprivileged:1.31.9-alpine
COPY nginx/feeding-futures.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/health/live"]
