# ── build stage: compile the React/Vite frontend ──
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ── runtime stage: Node server + prod deps only ──
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY schemas ./schemas
COPY --from=build /app/dist ./dist
EXPOSE 3001
CMD ["node", "server.js"]
