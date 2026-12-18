FROM node:24-alpine AS packages
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM packages AS server
ENV NODE_ENV=production TZ=Asia/Kolkata
COPY api.mjs agent.mjs vision.mjs common.mjs auth.mjs operations.mjs extract.mjs migrate.mjs bootstrap.mjs ./
COPY app/workflow.mjs app/models.mjs app/patient-details.mjs app/
COPY app/agent/schema.mjs app/agent/
COPY sql sql
USER node
CMD ["node","api.mjs"]

FROM packages AS compile
ENV NEXT_TELEMETRY_DISABLED=1
COPY app app
COPY tsconfig.json next.config.mjs ./
RUN npx next build --webpack

FROM node:24-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=compile --chown=node:node /app/.next/standalone ./
COPY --from=compile --chown=node:node /app/.next/static ./.next/static
USER node
CMD ["node","server.js"]
