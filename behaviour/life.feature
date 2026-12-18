@UC-JOURNEYS-11
Feature: A step's life on the page
  Under a step's more, the person closes it with a line or reopens it, sets it aside or resumes it, and drops it
  with a line.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Card"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the person opens the journey of "Checkout"

  Scenario: Close a step with a line, then reopen it
    When the person closes "A shopper fills the cart" with “merged in gh#1”
    Then the page lists "1. A shopper fills the cart · gh#1 (closed); 2. A card is charged · gh#2"
    And "A shopper fills the cart" reads "Closed: merged in gh#1"
    When the person reopens "A shopper fills the cart"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A card is charged · gh#2"

  Scenario: Set a step aside, and the next step passes over it; resume it
    When the person sets "A shopper fills the cart" aside
    Then the page lists "1. A shopper fills the cart · gh#1 (set aside); 2. A card is charged · gh#2"
    And the footer reads "Next: 2. A card is charged | 0/2 done"
    When the person resumes "A shopper fills the cart"
    Then the footer reads "Next: 1. A shopper fills the cart | 0/2 done"

  Scenario: Drop a step with a line
    When the person drops "A card is charged" with “not needed after all”
    Then the page lists "1. A shopper fills the cart · gh#1"

  Scenario: A step is not closed without a line
    When the person tries to close "A card is charged" with “”
    Then the page is refused with "line"
