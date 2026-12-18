@UC-JOURNEYS-18
Feature: An agent points the page at a step
  While an agent talks the person through a journey, focus_step brings the step it is on into view and lights it,
  with one line of the agent's beside it.

  Scenario: The page lights the step the agent is on, with its line
    Given Root holds "Checkout"
    And "Checkout" holds "Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"
    And the person opens the journey of "Checkout"
    When the agent points at "Receipt" in "Checkout", saying "This is where we are"
    Then the agent reads "A Journeys page is open on this epic and shows it at once."
    And the page lights step 2 with "This is where we are"
    And the footer reads "Step 2 · A receipt is mailed | Next: 1. A card is charged | 0/2 done"
