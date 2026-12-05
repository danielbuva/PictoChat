# Reproducible WebAssembly build of melonDS for PictureChat.
#   docker build -t dualscreen-melonds scripts/cores/melonds
#   docker run --rm -v "$PWD/client/public/cores/melonds:/out" dualscreen-melonds
# On Apple silicon add --build-arg EMSDK_TAG=4.0.10-arm64 (same emscripten).
ARG EMSDK_TAG=4.0.10
FROM emscripten/emsdk:${EMSDK_TAG}
ARG MELONDS_REPO=https://github.com/melonDS-emu/melonDS
ARG MELONDS_COMMIT=ff972523f8a70e877dd054439876c3c8c6b79197
RUN git init /melonds && cd /melonds \
 && git remote add origin "$MELONDS_REPO" \
 && git fetch --depth 1 origin "$MELONDS_COMMIT" \
 && git checkout --quiet FETCH_HEAD
COPY frontend /frontend
COPY build-inner.sh /build-inner.sh
WORKDIR /work
CMD ["/build-inner.sh"]
