@UC-JOURNEYS-27
Feature: The /journey skill
  Journeys offers a skill for designing a journey, and its text has the agent write through the door.

  Scenario: Kehikot reads the skill Journeys offers
    When Kehikot reads the skills Journeys offers
    Then Journeys offers "journey"
    And the text of "journey" has the agent use "set_step" and "set_dependency"
