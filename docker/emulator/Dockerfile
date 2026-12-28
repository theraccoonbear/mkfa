# The Android toolchain with an emulator and a system image, for tests on a
# device. Built and run by scripts/android.sh --emulator. The system image is
# plain Android without Google's services, at the API level the app targets.
ARG ANDROID_IMAGE
FROM ${ANDROID_IMAGE}
# The emulator loads these even without a window.
RUN printf 'APT::Snapshot "20261220T000000Z";\nAcquire::Retries "5";\n' >/etc/apt/apt.conf.d/90pinned; \
    apt-get update; \
    apt-get install -y --no-install-recommends libx11-6 libx11-xcb1 libxext6; \
    rm -rf /var/lib/apt/lists/*
RUN fetch-sdk emulator-linux_x64-16970787.zip a4405349d8a9c52136ab7861e5331dc40e85574bd91cb8889a298a2ff4c52e26 emulator
RUN fetch-sdk sys-img/android/x86_64-36_r02.zip e1b9d9fb665001ef27b16e57d8762a2d54aec6bff617e17506edb8676667b9da system-images/android-36/default/x86_64
