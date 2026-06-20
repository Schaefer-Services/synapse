FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build

RUN npm prune --production

RUN mkdir -p /app/data

EXPOSE 12800

CMD ["node", "dist/server.js"]
