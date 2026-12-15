package com.atlas;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
class Problems {
  @ExceptionHandler(DataIntegrityViolationException.class)
  ProblemDetail invalidChange() {
    return ProblemDetail.forStatusAndDetail(
        HttpStatus.CONFLICT, "Conflito de integridade. Confira os dados e a versão atual.");
  }
}
