FROM runtime
COPY --from=packages --chown=10001:10001 /multi-manager/ /opt/scramjet/
USER 10001:10001
EXPOSE 11000 2443 2444
ENTRYPOINT ["/opt/scramjet/node_modules/.bin/multi-manager"]
