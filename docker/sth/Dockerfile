FROM runtime
COPY --from=packages --chown=10001:10001 /sth/ /opt/scramjet/
USER 10001:10001
EXPOSE 8000 8001 2444 2445
ENTRYPOINT ["/opt/scramjet/node_modules/.bin/scramjet-transform-hub"]
CMD ["--runtime-adapter=process"]
