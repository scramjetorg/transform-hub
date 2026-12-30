FROM packages AS assembled
COPY docker/sth/sth.yaml /sth/etc/scramjet/sth.yaml

FROM runtime
COPY --from=assembled --chown=10001:10001 /sth/ /opt/scramjet/
USER 10001:10001
EXPOSE 2444/tcp
ENTRYPOINT ["/opt/scramjet/node_modules/.bin/scramjet-transform-hub"]
CMD ["--config", "/opt/scramjet/etc/scramjet/sth.yaml"]
