Feature: Work from a step on the canvas

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Card, Cart"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "Charge" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "Fill" for "Cart", naming "gh#3"
    And the person opens the journey of "Checkout"

  @UC-JOURNEYS-4 @UC-JOURNEYS-8
  Scenario: Follow a closed issue
    Given the tracker reports the first issue closed
    When the person follows its card
    Then the viewer gets the issue URL without a new tab

  @UC-JOURNEYS-7
  Scenario: Change the canvas pick
    When the person picks Charge, picks every step and clears
    Then the canvas receives one issue, both and none

  @UC-JOURNEYS-14
  Scenario: Review before starting
    When the person presses Start on Charge
    Then the host gets the brief for Card and the page leaves the choice to the person

  @UC-JOURNEYS-17
  Scenario: Step sections
    When the person opens the sections of Charge
    Then actions, turn, outcomes and links address Charge

  @UC-JOURNEYS-19
  Scenario: Explain closure
    Given the tracker reports the first issue closed
    When the person marks it a duplicate of "gh#3"
    Then the card explains that it duplicates "gh#3"

  @UC-JOURNEYS-24
  Scenario: Work from the step conversation
    When the person adds "Paid" to the Done when of "Charge"
    And the step conversation links and unlinks a change, notes progress, ticks Paid and creates a follow-up
    Then each edit offers Take back and the follow-up appears
    And the Done when of "Charge" reads "[x] Paid"

  @UC-JOURNEYS-15 @UC-JOURNEYS-24
  Scenario: Only the person closes the step
    When the step conversation reports completion
    Then the Inbox asks about Charge
    When the person answers "not-yet"
    Then the page lists "1. Charge · gh#2; 2. Fill · gh#3"
    When the step conversation reports completion
    And the person answers "close"
    Then "Charge" reads "Closed: Paid by card"
