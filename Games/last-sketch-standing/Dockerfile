# Optional alternative to Render's Node runtime (any Docker host).
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
# Hosts usually inject PORT; 8787 is the local default.
ENV PORT=8787
EXPOSE 8787
CMD ["npm", "start"]
