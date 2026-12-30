FROM packages AS assembled
COPY docker/multi-manager/config.json /multi-manager/etc/scramjet/multi-manager.json

FROM runtime
COPY --from=assembled --chown=10001:10001 /multi-manager/ /opt/scramjet/
USER 10001:10001
EXPOSE 2443/tcp
ENTRYPOINT ["/opt/scramjet/node_modules/.bin/multi-manager"]
CMD ["--config", "/opt/scramjet/etc/scramjet/multi-manager.json"]
