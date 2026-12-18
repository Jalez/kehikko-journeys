@UC-JOURNEYS-22
Feature: An agent changes a step's life
  An agent closes, reopens, sets aside, moves out and drops a step. A move shows the person a Take back; the agent
  can take it back too. (Making an epic of a standalone step: alone.feature.)

  Background:
    Given Root holds "Checkout, Returns"
    And "Checkout" holds "Cart, Refund"
    And the journey of "Checkout" is begun
    And the journey of "Returns" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A refund is paid" for "Refund", naming "gh#5"
    And an agent's conversation is in "Checkout"

  Scenario: The agent closes a step with a line, and reopens it
    When the agent closes "Cart" with “merged in gh#1”
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1 (closed); 2. A refund is paid · gh#5"
    When the agent reopens "Cart"
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A refund is paid · gh#5"

  Scenario: The agent sets a step aside and drops another
    When the agent sets "Cart" aside
    And the agent drops "Refund" with “returns are another epic”
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1 (set aside)"

  Scenario: The agent moves a step out, the person sees the move, and the agent takes it back
    When the agent moves "Refund" to the journey of "Returns"
    And the person opens the journey of "Returns"
    Then the page lists "1. A refund is paid · gh#5"
    And the page offers a Take back of "An agent moved"
    When the agent takes back the move
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A refund is paid · gh#5"
