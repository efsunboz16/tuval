# k6 with the Server-Sent Events extension, built here so a run needs nothing online but
# the images (docs/YUK-TESTI.md). k6 has no SSE of its own; xk6-sse is a community module.
# k6 2.3.0, not 2.4: on 2.4 the extension's client reaches the script empty
# (phymbert/xk6-sse#90); move up once a release has the fix.
FROM grafana/xk6:1.5.1 AS build
RUN xk6 build v2.3.0 --with github.com/phymbert/xk6-sse@v0.2.0 --output /tmp/k6

FROM grafana/k6:2.3.0
COPY --from=build /tmp/k6 /usr/bin/k6
