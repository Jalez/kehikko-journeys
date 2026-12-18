@UC-JOURNEYS-10
Feature: Writing steps on the page
  The person writes a step's title, words and references, moves a step and removes one.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the person opens the journey of "Checkout"

  Scenario: The person writes a step for a part that has none
    When the person writes the step of "Receipt" as "A receipt is mailed", naming "gh#3, !9"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A card is charged · gh#2; 3. A receipt is mailed · gh#3, !9"

  Scenario: The person rewords a step
    When the person rewrites "A card is charged" as "A card or a wallet is charged", naming "gh#2, gh#4"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A card or a wallet is charged · gh#2, gh#4"

  Scenario: The person moves a step and removes one
    When the person moves "A card is charged" to 1
    Then the page lists "1. A card is charged · gh#2; 2. A shopper fills the cart · gh#1"
    When the person removes "A shopper fills the cart"
    Then the page lists "1. A card is charged · gh#2"
