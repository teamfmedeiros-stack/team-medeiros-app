FROM node:24-alpine
WORKDIR /app
COPY package.json server.js seed.js index.html app.js styles.css logo.jpg ./
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
