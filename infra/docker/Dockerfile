# Một image duy nhất cho api, worker, ops-cli và web tĩnh (DSN-1/CMP-16, RZ-77, DM-36).
# Build một lần ở CI từ gốc repo, rồi staging và production chạy đúng digest đó:
#   docker build -f infra/docker/Dockerfile --build-arg RELEASE_VERSION=<git sha> .
# Cùng một image, bốn cách chạy (Compose đặt command):
#   node dist/main.js                    api (mặc định)
#   node dist/worker.js [lệnh]           worker và các lệnh worker
#   node dist/ops-cli/main.js <lệnh>     lệnh vận hành
#   node dist/db/migrate-cli.js          áp migration (dist/db/migrations/*.sql đi theo asset của nest build)
#   /usr/local/bin/web-static-entrypoint.sh   chép web từ /opt/web vào volume và sinh config.json
# Ngữ cảnh build được lọc bởi .dockerignore ở gốc repo; các COPY dưới đây chỉ nêu đúng các tệp cần.

FROM node:24.21.0-alpine3.23@sha256:9ec4a2e289874ed0d722e1772ec2de45d2801541db8612f3638b26f128c69ac2 AS base
# Cùng phiên bản với "packageManager" của package.json gốc.
# Hạn chế đã biết: `npm install` không kiểm hash của gói pnpm. Hướng tốt hơn: corepack với hash trong packageManager
# ("pnpm@12.15.0+sha512.…") để build lại luôn nhận đúng byte đã duyệt.
RUN npm install --global pnpm@12.15.0
WORKDIR /repo

# Giai đoạn build: cài theo lockfile, build web (vite) và api (nest build, kèm asset migration).
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY infra/package.json infra/package.json
RUN pnpm install --frozen-lockfile --filter @mail-alias/api --filter @mail-alias/web
COPY apps/api/nest-cli.json apps/api/tsconfig.json apps/api/
COPY apps/api/src apps/api/src
COPY apps/web/index.html apps/web/tsconfig.json apps/web/vite.config.ts apps/web/
COPY apps/web/src apps/web/src
RUN pnpm --filter @mail-alias/api build \
  && find apps/api/dist -name '*.test.*' -delete \
  && pnpm --filter @mail-alias/web build

# Giai đoạn phụ thuộc chạy: chỉ dependencies của api, không có devDependencies.
FROM build AS deploy
RUN pnpm --filter @mail-alias/api deploy --prod /out

# Giai đoạn cuối: chỉ gồm thứ cần để chạy.
FROM node:24.21.0-alpine3.23@sha256:9ec4a2e289874ed0d722e1772ec2de45d2801541db8612f3638b26f128c69ac2 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deploy /out/package.json ./package.json
COPY --from=deploy /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/web/dist /opt/web
COPY --chmod=755 infra/docker/web-static-entrypoint.sh /usr/local/bin/web-static-entrypoint.sh
# Thư mục volume web dùng chung với Caddy: volume mới thừa hưởng chủ sở hữu của thư mục này.
RUN mkdir -p /srv/web && chown node:node /srv/web
# Thư mục bản tạm tệp đính kèm (mail.temp_dir), volume upload-tmp: volume mới thừa hưởng chủ node để USER node ghi được.
RUN mkdir -p /var/lib/mail-alias/uploads && chown node:node /var/lib/mail-alias/uploads
# Không có giá trị mặc định: thiếu hoặc không phải git SHA thì build hỏng. Đặt ở cuối để đổi phiên bản
# chỉ làm lại các lớp từ đây.
ARG RELEASE_VERSION
RUN printf '%s' "$RELEASE_VERSION" | grep -Eq '^([0-9a-f]{40}|[0-9a-f]{64})$' || { echo 'RELEASE_VERSION phải là git SHA (40 hoặc 64 ký tự hex thường)' >&2; exit 1; }
ENV RELEASE_VERSION=$RELEASE_VERSION
USER node
CMD ["node", "dist/main.js"]
