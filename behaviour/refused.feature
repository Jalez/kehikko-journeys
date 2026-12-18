@UC-JOURNEYS-26
Feature: A call Journeys will not act on
  A call that names no space, from a conversation Kehikot did not place, and a call about a folder Kehikot does not
  vouch for as a project, are refused; nothing is written.

  Scenario: An agent with no place names no space
    Given Root holds "Checkout"
    And the journey of "Checkout" is begun
    When an agent with no place in Kehikot writes the step "A card is charged"
    Then the agent is refused with "Which space?"
    When the person opens the journey of "Checkout"
    Then the page lists ""

  Scenario: A folder Kehikot does not vouch for
    Given Root holds "Checkout"
    When the agent writes a step into a folder that is not a project
    Then the agent is refused with "is not a project open in Kehikot."
