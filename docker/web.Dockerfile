FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/widget/package.json apps/widget/
RUN npm install --workspace=@livechat/shared --workspace=@livechat/web --workspace=@livechat/widget
COPY packages/shared packages/shared
COPY apps/web apps/web
COPY apps/widget apps/widget
RUN npm run build:web && npm run build:widget

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY --from=builder /app/apps/widget/dist/widget.js /usr/share/nginx/html/widget.js
EXPOSE 80
