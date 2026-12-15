FROM apify/actor-node-playwright-chrome:24-1.66.0-slim

COPY --chown=myuser:myuser package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=myuser:myuser src/ ./src/
COPY --chown=myuser:myuser .actor/ ./.actor/
CMD ["node", "src/main.js"]
