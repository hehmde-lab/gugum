# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM gradle:8.10.1-jdk21 AS build
WORKDIR /workspace
# Keep resolved artifacts in an exportable layer outside the Gradle image's volume.
ENV GRADLE_USER_HOME=/workspace/gradle-home
COPY build.gradle settings.gradle gradle.properties ./
COPY gradle/spotless-baseline.sha256 gradle/
RUN gradle --no-daemon resolveBootJarDependencies

COPY src/main src/main
RUN --network=none gradle --no-daemon --offline bootJar

FROM eclipse-temurin:21-jre AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 gugum \
    && useradd --uid 10001 --gid 10001 --create-home --shell /usr/sbin/nologin gugum
COPY --link --from=build --chmod=0444 /workspace/build/libs/*.jar /app/app.jar
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java","-jar","/app/app.jar"]
