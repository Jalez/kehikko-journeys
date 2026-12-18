Feature: A step that stands alone
  A step moved out to stand alone is a journey of its own, holding that one step; made an epic, it is an ordinary
  epic with the step as its first. The person sees each with Take back. A project on the tree of spaces has no space
  for a step to stand alone in, so these are walked in a project still kept the flat way.

  Background:
    Given the project keeps its journeys the flat way, from before the tree of spaces
    And Root holds "Checkout"
    And "Checkout" holds "Cart, Refund"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "A shopper fills the cart" for "Cart", naming "gh#1"
    And the journey of "Checkout" has the step "A refund is paid" for "Refund", naming "gh#5"

  @UC-JOURNEYS-12
  Scenario: The person lets a step stand alone, makes it an epic, and takes that back
    Given the person opens the journey of "Checkout"
    When the person lets "A refund is paid" stand alone
    Then the page lists "1. A shopper fills the cart · gh#1"
    When the person opens the step that stands alone
    Then the page lists "1. A refund is paid · gh#5"
    And it stands alone
    When the person makes it an epic
    Then it does not stand alone
    When the person takes back making it an epic
    Then it stands alone

  @UC-JOURNEYS-22
  Scenario: The agent makes an epic of a step that stands alone
    Given an agent's conversation is in "Checkout"
    When the agent lets step 2 stand alone
    Then the agent reads "to stand alone"
    When the agent makes an epic of the step that stands alone
    And the person opens the epic made of that step
    Then it does not stand alone
    And the page lists "1. A refund is paid · gh#5"
