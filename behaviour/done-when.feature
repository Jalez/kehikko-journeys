@UC-JOURNEYS-13
Feature: Done when
  A step keeps a list of outcomes it is done by, and the person ticks them. A tick completes nothing by itself.

  Scenario: Outcomes are added and ticked, and the step stays open
    Given Root holds "Checkout"
    And "Checkout" holds "Card"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the person opens the journey of "Checkout"
    When the person adds “The change is merged” to the Done when of "A card is charged"
    And the person adds “A real card was charged once” to the Done when of "A card is charged"
    And the person ticks “The change is merged” on "A card is charged"
    Then the Done when of "A card is charged" reads "[x] The change is merged; [ ] A real card was charged once"
    And the page lists "1. A card is charged · gh#2"
    And the footer reads "Next: 1. A card is charged | 0/1 done"
