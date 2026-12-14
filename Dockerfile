FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV PORT=3000
EXPOSE 3000

# Las citas se guardan en /app/data: monta un volumen ahí para no perderlas
VOLUME ["/app/data"]

CMD ["node", "src/server.js"]
