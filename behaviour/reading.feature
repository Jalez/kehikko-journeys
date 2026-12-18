@UC-JOURNEYS-1
Feature: The journey of the space I am in
  A space's journey is its steps, in order, each the step of one of its sub-spaces, with the issues and changes it
  names. It is the same at every depth, Root included.

  Scenario: A space's journey reads its steps in order, with what each names
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Pay"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A shopper pays with a card" for "Pay", naming "gh#2, !7"
    When the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A shopper pays with a card · gh#2, !7"
    And step 2 is the step of "Pay"

  Scenario: Root has a journey of its own
    Given Root holds "Search, Checkout"
    And the journey of "Root" is begun
    And the journey of "Root" has the step "A shopper finds a product" for "Search", naming "gh#10"
    When the person opens the journey of "Root"
    Then the page lists "1. A shopper finds a product · gh#10"

  Scenario: A space with no journey says so
    Given Root holds "Checkout"
    When the person opens the journey of "Checkout"
    Then the page is told “this project does not hold a journey called "checkout"”
