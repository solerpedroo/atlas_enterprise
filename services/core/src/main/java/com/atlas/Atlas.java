package com.atlas;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.security.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableScheduling
@SpringBootApplication
@OpenAPIDefinition(
    info = @io.swagger.v3.oas.annotations.info.Info(title = "Atlas Core", version = "1.0.0"),
    servers = @io.swagger.v3.oas.annotations.servers.Server(url = "/"),
    security = @SecurityRequirement(name = "bearer"))
@SecurityScheme(
    name = "bearer",
    type = SecuritySchemeType.HTTP,
    scheme = "bearer",
    bearerFormat = "JWT")
public class Atlas {
  public static void main(String[] args) {
    SpringApplication.run(Atlas.class, args);
  }
}
