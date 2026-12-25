FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node lib ./lib
COPY --chown=node:node public ./public
COPY --chown=node:node server.mjs ./
RUN mkdir data && chown node:node data
USER node
EXPOSE 3000
CMD ["npm", "start"]
