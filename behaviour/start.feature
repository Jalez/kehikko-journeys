@UC-JOURNEYS-23
Feature: An agent asks Kehikot to start a step
  start_step asks Kehikot to have an agent start on one step, told what the plan says of it. Kehikot asks the person;
  nothing starts unless they say so.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Card"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And an agent's conversation is in "Checkout"

  Scenario: Kehikot is asked, and the brief is the plan's
    When the agent starts "Card"
    Then the agent reads "Kehikot asked the person about step 1 of checkout, “A card is charged”. Nothing is started unless they say so."
    And Kehikot was asked to start "Step 1: A card is charged" in "Card"
    And the brief it was given names "gh#2 (its issue)"

  Scenario: A step that is not a space yet is not started
    Given the journey of "Checkout" has a step "Ship it" in no part
    When the agent starts step 2
    Then the agent reads "This step is not a space yet, so there is nowhere to start it"
    And Kehikot was asked to start nothing

  Scenario: With no agent on the kehikko, nothing is started
    Given no agent module is on the kehikko
    When the agent starts "Card"
    Then Kehikot was asked to start "Step 1: A card is charged" in "Card"
    And the agent does not read "Kehikot asked the person"
