@UC-JOURNEYS-9
Feature: Beginning a journey
  A space with no journey gets one from the page. It starts from what Kehikot holds for the space: its sub-spaces
  are the parts its steps will be the steps of.

  Scenario: The person begins the journey of a space
    Given Root holds "Checkout"
    And "Checkout" holds "Cart, Pay"
    When the person begins the journey of "Checkout"
    And the person opens the journey of "Checkout"
    Then the page lists ""
    And the parts with no step yet are "Cart, Pay"

  Scenario: A journey is begun once
    Given Root holds "Checkout"
    And the journey of "Checkout" is begun
    When the person begins the journey of "Checkout"
    Then the page is refused with "already"
