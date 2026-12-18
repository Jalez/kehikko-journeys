Feature: Kinds of work
  The project's kinds of work: a name, the words a step's conversation is told first, and a default Done when. Four
  ship. The person edits them in Settings › Kinds, and an agent through its tools; each edit can be taken back.

  @UC-JOURNEYS-16
  Scenario: Four kinds ship
    Given Root holds "Checkout"
    When the person opens Settings › Kinds
    Then the kinds read "Development, Review, CI fix, Investigation"

  @UC-JOURNEYS-16
  Scenario: The person adds a kind, and takes it back
    Given Root holds "Checkout"
    When the person adds the kind "Design" whose words are "Sketch it first" and which is done when "The sketch is agreed"
    And the person opens Settings › Kinds
    Then the kinds read "Development, Review, CI fix, Investigation, Design"
    And the kind "Design" is done when "The sketch is agreed"
    When the person takes back the last edit of the kinds
    And the person opens Settings › Kinds
    Then the kinds read "Development, Review, CI fix, Investigation"

  @UC-JOURNEYS-16
  Scenario: An epic names its steps' kind and the words every step keeps to
    Given Root holds "Checkout"
    And the journey of "Checkout" is begun
    And the person opens the journey of "Checkout"
    When the person makes "Checkout" of the kind "Review", keeping to “Never push to main”
    Then the journey is of the kind "review", keeping to "Never push to main"

  @UC-JOURNEYS-25
  Scenario: An agent adds, moves and removes kinds, and the person sees each with Take back
    Given Root holds "Checkout"
    When the agent adds the kind "Design" whose words are "Sketch it first"
    And the agent moves the kind "Design" up
    And the person opens Settings › Kinds
    Then the kinds read "Development, Review, CI fix, Design, Investigation"
    And Settings › Kinds offers 2 edits to take back
    When the agent removes the kind "Review"
    And the agent lists the kinds
    Then the agent reads "3. design	Design"
    And the agent does not read "review	Review"
