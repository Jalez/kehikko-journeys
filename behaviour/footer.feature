@UC-JOURNEYS-5
Feature: The footer
  It says how many steps are done, how many a gate blocks, and which step is next.

  Scenario: Closed steps count as done, and the next step is the first one open
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"
    And the person opens the journey of "Checkout"
    When the person closes "A shopper fills the cart" with “merged in gh#1”
    Then the footer reads "Next: 2. A card is charged | 1/3 done"

  Scenario: A journey whose every step is closed names no next step
    Given Root holds "Checkout"
    And "Checkout" holds "Cart"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the person opens the journey of "Checkout"
    When the person closes "A shopper fills the cart" with “done”
    Then the footer reads "1/1 done"
