# OMR service: Audiveris (unmodified, AGPL-3.0, run as a separate process) behind server.mjs.
# Audiveris source and releases: https://github.com/Audiveris/audiveris/releases
# Best-effort: this image is not built in CI. Check the asset name on the release page when
# changing AUDIVERIS_VERSION.
FROM ubuntu:24.04

ARG AUDIVERIS_VERSION=5.11.0
ARG AUDIVERIS_DEB=Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl fontconfig \
  && curl -fsSL -o /tmp/audiveris.deb \
    "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/${AUDIVERIS_DEB}" \
  && apt-get install -y --no-install-recommends /tmp/audiveris.deb \
  && rm /tmp/audiveris.deb \
  && rm -rf /var/lib/apt/lists/*

# Node 22 from the official image (only the binary is needed: server.mjs uses built-ins only).
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node

RUN useradd --create-home omr
USER omr
WORKDIR /app
COPY server.mjs ./

ENV PORT=4319 \
  OMR_HOST=0.0.0.0 \
  OMR_COMMAND="/opt/audiveris/bin/Audiveris -batch -constant org.audiveris.omr.image.ImageLoading.pdfResolution=400 -export -output {out} {in}" \
  JAVA_TOOL_OPTIONS="-Djava.awt.headless=true"
EXPOSE 4319
CMD ["node", "server.mjs"]
