@UC-JOURNEYS-2
Feature: A journey as a tree
  Objectives with steps under them, steps that wait on other steps, and phases left to right.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Paying, Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper can pay" for "Paying", naming ""
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"

  Scenario: A step under an objective, and a step that waits on another
    When the agent files "Card" under "Paying" in "Checkout"
    And the agent files "Receipt" under "Paying" in "Checkout"
    And the agent says "Receipt" waits on "Card" in "Checkout"
    And the person opens the journey of "Checkout"
    Then on the page "A card is charged" is under "A shopper can pay"
    And on the page "A receipt is mailed" waits on "A card is charged"
    And the footer reads "Next: 2. A card is charged | 0/2 done"

  Scenario: Steps are put in phases
    When the agent gives "Checkout" the phases "Concepting, Finishing up"
    And the agent puts "Receipt" in the phase "Finishing up" in "Checkout"
    And the person opens the journey of "Checkout"
    Then the phases read "Concepting, Finishing up"
    And on the page "A receipt is mailed" is in the phase "Finishing up"
