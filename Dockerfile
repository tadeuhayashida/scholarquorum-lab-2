# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY public/ ./public/
COPY server/ ./server/
COPY src/ ./src/

RUN npm run build

FROM node:22-alpine
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY server.ts tsconfig.json vite.config.ts ./
COPY server/ ./server/
COPY LICENSE NOTICE ./

RUN chown -R node:node /app
USER node

EXPOSE 8080
CMD ["npm", "start"]
