FROM node:22-alpine

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./

ENV PORT=3010
ENV KTV_API=http://127.0.0.1:3001
EXPOSE 3010

CMD ["node", "server.js"]
