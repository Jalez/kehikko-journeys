@UC-JOURNEYS-21
Feature: An agent writes a journey
  Through the door only: it begins the journey, writes and patches its steps, moves and removes them, and writes the
  prose around them. The person reads every change on the page.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Card, Receipt"
    And an agent's conversation is in "Checkout"

  Scenario: The agent begins its space's journey and writes its steps
    When the agent begins its own journey
    Then the agent reads "Began the journey of the space checkout"
    When the agent writes the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the agent writes the step "A card is charged" for "Card", naming "gh#2"
    And the agent writes the step "A receipt is mailed" for "Receipt", naming "gh#3"
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A card is charged · gh#2; 3. A receipt is mailed · gh#3"

  Scenario: The agent patches, moves and removes steps
    Given the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"
    When the agent retitles "Card" as "A card or a wallet is charged"
    And the agent retitles "Cart" as "A cart is filled" and "Receipt" as "A receipt is sent" in one write
    And the agent moves "Receipt" to 1
    And the agent removes "Cart"
    And the person opens the journey of "Checkout"
    Then the page lists "1. A receipt is sent · gh#3; 2. A card or a wallet is charged · gh#2"

  Scenario: Several patches are all or nothing
    Given the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    When the agent retitles "Cart" as "A cart is filled" and "Nowhere" as "Something" in one write
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1"

  Scenario: The agent writes the journey's prose
    Given the journey of "Checkout" is begun
    When the agent titles its journey "Paying for a cart" with the lede "From a full cart to a receipt"
    And the person opens the journey of "Checkout"
    Then the journey is titled "Paying for a cart" with the lede "From a full cart to a receipt"
