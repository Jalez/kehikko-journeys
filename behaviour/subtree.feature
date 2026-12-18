@UC-JOURNEYS-6
Feature: Every journey under a space
  The person reads the journeys of a space and of every space under it, nested like the tree.

  Scenario: Root's subtree lists every space's journey, nested
    Given Root holds "Checkout, Search"
    And "Checkout" holds "Pay"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper pays" for "Pay", naming "gh#2"
    And the journey of "Pay" is begun
    When the person reads every journey under "Root"
    Then they read "Root: no journey; Checkout: 1 step; Pay: no steps; Search: no journey"

  Scenario: A sub-space's subtree holds only what is under it
    Given Root holds "Checkout, Search"
    And "Checkout" holds "Pay"
    And the journey of "Search" is begun
    And the journey of "Pay" is begun
    When the person reads every journey under "Checkout"
    Then they read "Checkout: no journey; Pay: no steps"
