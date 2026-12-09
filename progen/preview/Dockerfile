# proGen Flow, isolated preview only. Built from branch progen-flow with VITE_PROGEN_FLOW=1.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/flow
COPY output ./.output
COPY template.db /opt/flow/template.db
COPY entrypoint.sh /opt/flow/entrypoint.sh
RUN chmod 755 /opt/flow/entrypoint.sh && mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3020 NITRO_HOST=0.0.0.0 NITRO_PORT=3020 BEATDESIGN_DATA_DIR=/data PROGEN_FLOW=1
EXPOSE 3020
ENTRYPOINT ["/opt/flow/entrypoint.sh"]
