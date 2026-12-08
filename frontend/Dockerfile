FROM registry.access.redhat.com/ubi9/nginx-124
COPY api.conf /opt/app-root/etc/nginx.default.d/api.conf
COPY index.html /opt/app-root/src/
CMD nginx -g "daemon off;"
