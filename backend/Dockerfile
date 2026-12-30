FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ cmake ninja-build libdrogon-dev libpqxx-dev libpq-dev libjsoncpp-dev libhiredis-dev libgtest-dev uuid-dev libssl-dev zlib1g-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN cmake -S . -B /build -G Ninja -DCMAKE_BUILD_TYPE=Release && cmake --build /build --parallel 2 && ctest --test-dir /build --output-on-failure

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libdrogon1t64 libpqxx-7.10 libjsoncpp26 libhiredis1.1.0 curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY --from=build /build/raillock /build/postgres_tests ./
COPY entrypoint.sh .
ENV RAIL_BIND=0.0.0.0 PORT=8080 PGCONNECT_TIMEOUT=3
RUN mkdir -p /srv/uploads && chown 10001:10001 /srv/uploads
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/bin/sh","/srv/entrypoint.sh"]
CMD ["/srv/raillock"]
