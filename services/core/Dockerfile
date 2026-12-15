FROM docker.io/library/eclipse-temurin@sha256:5d7689f47d670aca766b9503a70bccc2d73b4eb9221ae8f714ae958313c4ce70
COPY target/atlas.jar /app.jar
RUN mkdir -p /var/lib/atlas && chown 10001:10001 /var/lib/atlas && chmod 700 /var/lib/atlas
USER 10001
ENTRYPOINT ["java","-Xmx448m","-jar","/app.jar"]
