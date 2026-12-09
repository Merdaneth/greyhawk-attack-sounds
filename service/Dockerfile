FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY scripts/classifier.js ./scripts/classifier.js
COPY sounds/catalog.json ./sounds/catalog.json
COPY service/*.mjs ./service/
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3188
CMD ["node", "service/server.mjs"]
