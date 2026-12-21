@UC-JOURNEYS-4
Feature: Review status on an open change

  Background:
    Given Root holds "Checkout"
    And "Checkout" holds "Card"
    And the journey of "Checkout" is begun
    And the journey of "Checkout" has the step "Charge" for "Card", naming "!7"
    And the person opens the journey of "Checkout"

  Scenario: The tracker gives no review status
    When the tracker reports an open change without a review status
    Then the change card shows "PR open" because "The change is open."

  Scenario: A review requirement says nothing about earlier reviews
    When the tracker reports an open change with review status "required"
    Then the change card shows "PR open" because "The change is open. The tracker says a review is required."

  Scenario: The tracker reports approval
    When the tracker reports an open change with review status "approved"
    Then the change card shows "In review" because "The tracker says it is approved."

  Scenario: A reviewer requests changes
    When the tracker reports an open change with review status "changes-requested"
    Then the change card shows "In review" because "A reviewer has asked for changes."
