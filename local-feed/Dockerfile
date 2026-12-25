FROM python:3.12-slim
WORKDIR /app
COPY local-feed/feed.py local-feed/ingest.py local-feed/webapp.py \
     local-feed/catalog.py local-feed/public_feed.py local-feed/pr_sync.py local-feed/personal.py local-feed/x_posts.py \
     local-feed/manifest.webmanifest local-feed/sw.js \
     local-feed/live-bootstrap.js local-feed/live-client.js /app/local-feed/
COPY prototype/template.html prototype/reader.css prototype/reader.js prototype/feed-core.cjs prototype/mesh.js prototype/stream.js /app/prototype/
ENV PYTHONDONTWRITEBYTECODE=1 FEED_DB=/data/feed.sqlite3 FEED_HOST=0.0.0.0 FEED_PORT=8765 FEED_INTERVAL=1800
RUN mkdir -p /data && chown 65532:65532 /data
USER 65532:65532
VOLUME ["/data"]
EXPOSE 8765
CMD ["python","local-feed/feed.py","serve"]
