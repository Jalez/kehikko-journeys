@UC-JOURNEYS-12
Feature: Moving a step to another journey
  A step moves to the end of another journey, keeping its words and references. The move shows a Take back, which
  puts it back. (Standing alone, and making an epic: alone.feature.)

  Background:
    Given Root holds "Checkout, Returns"
    And "Checkout" holds "Cart, Refund"
    And the journey of "Checkout" is begun
    And the journey of "Returns" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A refund is paid" for "Refund", naming "gh#5"
    And the person opens the journey of "Checkout"

  Scenario: A step moved to another journey, and taken back
    When the person moves "A refund is paid" to the journey of "Returns"
    Then the page lists "1. A shopper fills the cart · gh#1"
    When the person opens the journey of "Returns"
    Then the page lists "1. A refund is paid · gh#5"
    When the person takes back the move
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A refund is paid · gh#5"
