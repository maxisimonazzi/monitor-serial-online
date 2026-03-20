# 1. Compila la app con Node: el mismo `npm run build` que en tu PC.
#    BASE_PATH es el prefijo público sin barra final; vacío = raíz del dominio.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG BASE_PATH=
RUN BASE_PATH="${BASE_PATH}" npm run build

# 2. El nginx del Hub con lo compilado. Nada más.
FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
