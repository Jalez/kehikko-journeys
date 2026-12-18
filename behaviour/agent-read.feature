@UC-JOURNEYS-20
Feature: An agent reads journeys
  list_journeys lists the journeys of a space and below; get_journey reads one whole; next_step names the first
  step free to start.

  Background:
    Given Root holds "Checkout, Search"
    And "Checkout" holds "Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Search" is begun
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"
    And an agent's conversation is in "Checkout"

  Scenario: The agent lists every journey from Root
    When the agent lists the journeys of "Root"
    Then the agent reads "checkout	2 steps	2 refs	Checkout"
    And the agent reads "search	no steps written yet	0 refs	Search"

  Scenario: The agent reads its own space's journey and the step to take next
    When the agent reads its own journey
    Then the agent reads “"title": "A card is charged"”
    And the agent reads “"title": "A receipt is mailed"”
    When the agent asks for the next step
    Then the agent reads "Next on checkout: step 1, “A card is charged” (id card). Its issue is gh#2. Nothing has to be done before it."

  Scenario: An issue the agent says is closed counts as done
    When the agent asks for the next step, saying "gh#2" is closed
    Then the agent reads "step 2, “A receipt is mailed”"
