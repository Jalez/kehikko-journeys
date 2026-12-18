Feature: A step that stands alone
  A step moved out to stand alone is a journey of its own, holding that one step; made an epic, it is an ordinary
  epic with the step as its first. On the tree of spaces a journey is a space's, so a step stands alone in a space of
  its own at Root, which Kehikot makes: the person's Stand alone asks it, and an agent makes it with the kehikko door
  first. Each move shows a Take back; the space Kehikot made stays, for only the person removes a space.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Refund"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A refund is paid" for "Refund", naming "gh#5"

  @UC-JOURNEYS-12
  Scenario: The person lets a step stand alone in a space of its own, makes it an epic, and takes that back
    Given the person opens the journey of "Checkout"
    When the person lets "A refund is paid" stand alone
    Then Kehikot made the space "A refund is paid" at Root
    And the page lists "1. A shopper fills the cart · gh#1"
    When the person opens the journey of "A refund is paid"
    Then the page lists "1. A refund is paid · gh#5"
    And it stands alone
    When the person makes it an epic
    Then it does not stand alone
    When the person takes back making it an epic
    Then it stands alone

  @UC-JOURNEYS-12
  Scenario: Taking back the move puts the step back, and the space stays without a journey
    Given the person opens the journey of "Checkout"
    When the person lets "A refund is paid" stand alone
    And the person takes back the move
    And the person opens the journey of "Checkout"
    Then the page lists "1. A shopper fills the cart · gh#1; 2. A refund is paid · gh#5"
    When the person opens the journey of "A refund is paid"
    Then the page is told “this project does not hold a journey called "a-refund-is-paid"”

  @UC-JOURNEYS-22
  Scenario: An agent is told to have the space made first, then lets the step stand alone in it
    Given an agent's conversation is in "Checkout"
    When the agent lets "Refund" stand alone
    Then the agent reads "a space of its own"
    And the agent reads "Nothing was moved."
    Given Kehikot made the space "A refund is paid" at Root for the agent
    When the agent lets "Refund" stand alone in "A refund is paid"
    Then the agent reads "to stand alone, as a-refund-is-paid"
    When the agent makes an epic of "A refund is paid"
    And the person opens the journey of "A refund is paid"
    Then it does not stand alone
    And the page lists "1. A refund is paid · gh#5"

  @UC-JOURNEYS-22
  Scenario: A space that has a journey already is not one to stand alone in
    Given an agent's conversation is in "Checkout"
    And Kehikot made the space "Refunds" at Root for the agent
    And the journey of "Refunds" is begun
    When the agent lets "Refund" stand alone in "Refunds"
    Then the agent reads "has a journey already"
    And the agent reads "Nothing was moved."
