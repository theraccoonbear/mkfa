# The Android toolchain (ADR-0004, ADR-1004). Built and run by scripts/android.sh,
# which passes node.ref as NODE_IMAGE so that app and tests use the same Node.
# Versions follow React Native's gradle/libs.versions.toml; Gradle and the JDK
# come from the base image, which must match the Gradle version of Expo's template.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS node

FROM public.ecr.aws/docker/library/gradle@sha256:549ab76a04fc532f37945d689207a3fb2642350b1235901eb652c93dae218dd0
ENV ANDROID_HOME=/opt/android-sdk
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]
COPY fetch.sh /usr/local/bin/fetch-sdk
RUN fetch-sdk android-ndk-r27b-linux.zip 33e16af1a6bbabe12cad54b2117085c07eab7e4fa67cdd831805f0e94fd826c1 ndk/27.1.12297006
RUN fetch-sdk platform-37.0_r02.zip 840b23e827f96e64aea4c89a1194aac3dc5f6bad37edb231c5c795d890330e8d platforms/android-37.0; \
    fetch-sdk build-tools_r37_linux.zip 01af179347cbcd9c208b7f8171f7b21f6dd1d2f85bcd15e88caa51d5d7b86060 build-tools/37.0.0; \
    fetch-sdk build-tools_r36_linux.zip 5d9ac77fb6ff43d9da518a337b4fcf8f9097113df531d99ccefe80ef7ce8250b build-tools/36.0.0; \
    fetch-sdk platform-tools_r37.0.4-linux.zip dc3b78d8707b2163a510bc6a4715315e7735df71282d5112544fceeb96ad9ec8 platform-tools; \
    fetch-sdk cmake-3.30.5-linux.zip f225225f5c83afa456c00b4a4c50369ec618db45f09bef53906c5ff321063356 cmake/3.30.5
COPY platform-package.xml /opt/android-sdk/platforms/android-37.0/package.xml
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx; \
    ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm; \
    node --version; npx --version
