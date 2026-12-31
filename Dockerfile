FROM python:3.14-alpine@sha256:9d944bbbe74e157fd2489f44c5217fdf29c5edde90a11f1a99626570ae0ce193 AS prepare
WORKDIR /build
COPY extract.py site.zip ./
RUN python extract.py site.zip /public

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
ENV PORT=8080
COPY --from=prepare /public/ /srv/fiscaliza/
COPY nginx.conf.template /etc/fiscaliza.template
USER 101
CMD ["sh", "-ec", "envsubst '${PORT}' < /etc/fiscaliza.template > /tmp/fiscaliza.conf && exec nginx -c /tmp/fiscaliza.conf -g 'daemon off;'"]
