@ci-verser2
Feature: Routed streaming response failure
  Scenario: A local routed response failure does not kill the hub boundary
    Given a local routed forward response has started streaming
    When the upstream response body fails asynchronously
    Then the local hub boundary survives and serves an independent request
