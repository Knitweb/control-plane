# Control-plane image. The base is pinned by version tag and digest; re-pin on purpose
# (docs/deployment-hardening.md): a new pin is a new review.
FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src ./src
RUN npm run build && rm -rf dist/test

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
ENV NODE_ENV=production
WORKDIR /app
# package.json carries "type": "module", which dist/ needs. There are no runtime dependencies.
COPY --from=build /src/package.json ./
COPY --from=build /src/dist ./dist
# The outbox volume mounts here; it must belong to the unprivileged user.
RUN mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
USER node
EXPOSE 8787
CMD ["node", "dist/server.js"]
