FROM runtime
COPY --from=packages --chown=10001:10001 /si/ /opt/scramjet/
USER 10001:10001
ENV SCRAMJET_HOME=/var/lib/si
ENTRYPOINT ["/opt/scramjet/node_modules/.bin/si"]
CMD ["--help"]
