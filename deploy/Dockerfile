# صورة نسخة الاختبار لمنصة هجوم أثناء النقل التدريجي:
# خدمة .NET (ASP.NET Core 10) هي الواجهة على $PORT، والخادم الحالي (Node) داخليًا على 127.0.0.1:3001 لما لم يُنقل بعد.
# البناء من جذر المستودع:  docker build -f deploy/Dockerfile -t hojoom:staging .
# المصادر: صور مايكروسوفت الرسمية + Node الرسمي من nodejs.org بنسخة ثابتة وبصمة SHA-256.

ARG NODE_VERSION=22.21.1
ARG NODE_SHA256=680d3f30b24a7ff24b98db5e96f294c0070f8f9078df658da1bce1b9c9873c88

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG NODE_VERSION
ARG NODE_SHA256
# اختياري للبناء خلف وسيط شبكة بشهادة خاصة: --secret id=ca,src=<ملف الشهادة> (لا يصل للصورة النهائية)
RUN --mount=type=secret,id=ca if [ -s /run/secrets/ca ]; then cp /run/secrets/ca /usr/local/share/ca-certificates/build-proxy.crt && update-ca-certificates; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
RUN apt-get update && apt-get install -y --no-install-recommends xz-utils && rm -rf /var/lib/apt/lists/* \
 && curl -fsSLo /tmp/node.tar.xz https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz \
 && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
 && mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 && rm /tmp/node.tar.xz
ENV PATH=/opt/node/bin:$PATH
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./web
RUN npm run build && npm prune --omit=dev
COPY dotnet/ ./dotnet/
RUN dotnet publish dotnet/src/Hojoom.Api -c Release -o /out/net/api /p:UseAppHost=false \
 && dotnet publish dotnet/src/Hojoom.Migrator -c Release -o /out/net/migrator /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 NODE_ENV=production PATH=/opt/node/bin:$PATH
RUN apt-get update && apt-get install -y --no-install-recommends tini postgresql-client && rm -rf /var/lib/apt/lists/*
COPY --from=build /opt/node /opt/node
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /out/net ./net
COPY package.json ./
COPY server ./server
COPY dotnet/ops ./ops
COPY deploy/start.sh ./start.sh
RUN chmod +x start.sh ops/*.sh && mkdir -p /data && chown app /data
USER app
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["./start.sh"]
