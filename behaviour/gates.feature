@UC-JOURNEYS-3
Feature: Gates
  What a step waits on that is not a step stands on it as a gate. The next step passes over a step an open gate
  holds; a gate marked done holds nothing.

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Card, Receipt"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A card is charged" for "Card", naming "gh#2"
    And the journey of "Checkout" has the step "A receipt is mailed" for "Receipt", naming "gh#3"

  @UC-JOURNEYS-21
  Scenario: An open gate holds its step, and the next step is the one after it
    When the agent adds the decision gate "Legal decides on card storage" for "legal", holding "Card" in "Checkout"
    And the person opens the journey of "Checkout"
    Then the gate "Legal decides on card storage" reads "decision: “Legal decides on card storage”, legal to act — open"
    And the footer reads "Next: 2. A receipt is mailed | 0/2 done · 1 blocked"

  Scenario: A gate marked done holds nothing
    Given the agent added the decision gate "Legal decides on card storage" for "legal", holding "Card" in "Checkout"
    When the agent marks the gate "Legal decides on card storage" done on the word of "the person" in "Checkout"
    And the person opens the journey of "Checkout"
    Then the gate "Legal decides on card storage" reads "decision: “Legal decides on card storage”, legal to act — done by the person"
    And the footer reads "Next: 1. A card is charged | 0/2 done"

  @UC-JOURNEYS-21
  Scenario: A gate that was never real is taken out
    Given the agent added the decision gate "Legal decides on card storage" for "legal", holding "Card" in "Checkout"
    When the agent removes the gate "Legal decides on card storage" in "Checkout"
    And the person opens the journey of "Checkout"
    Then the journey has no gates
    And the footer reads "Next: 1. A card is charged | 0/2 done"

  @UC-JOURNEYS-21
  Scenario: An Inbox answer survives a retry and reload without a conversation
    Given no agent module is on the kehikko
    And "Card" holds "Vault"
    And the journey of "Card" is begun
    And the journey of "Card" has the step "Save credentials" for "Vault", naming "gh#4"
    And the agent added the decision gate "May we store cards?" for "legal", holding "Vault" in "Card"
    When Inbox answers "May we store cards?" with "Only tokens" for "Vault" in "Card" and retries
    And the person opens the journey of "Card"
    Then the decision "May we store cards?" keeps "Only tokens" for "Vault"
    And the footer reads "Next: 1. Save credentials | 0/1 done"

  @UC-JOURNEYS-21
  Scenario: An inline reply cannot complete an external action
    Given the agent added the decision gate "Approve storage" for "legal", holding "Card" in "Checkout"
    When the decision "Approve storage" for "Card" in "Checkout" requires "gh#7" and Inbox tries to answer
    And the person opens the journey of "Checkout"
    Then the footer reads "Next: 2. A receipt is mailed | 0/2 done · 1 blocked"
