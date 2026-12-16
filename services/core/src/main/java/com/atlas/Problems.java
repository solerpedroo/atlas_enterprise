package com.atlas;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
class Problems {
  @ExceptionHandler(org.springframework.dao.PessimisticLockingFailureException.class)
  ProblemDetail conflict() {
    return ProblemDetail.forStatusAndDetail(
        HttpStatus.CONFLICT,
        "Conflito entre operações simultâneas. Atualize os dados e tente novamente.");
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ProblemDetail invalidChange() {
    return ProblemDetail.forStatusAndDetail(
        HttpStatus.CONFLICT, "Conflito de integridade. Confira os dados e a versão atual.");
  }
}
