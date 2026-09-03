import scenario0 from "../../../content/scenarios/administration.address_registration.v1.json";
import scenario1 from "../../../content/scenarios/administration.application_status.v1.json";
import scenario2 from "../../../content/scenarios/administration.immigration_office.v1.json";
import scenario3 from "../../../content/scenarios/administration.required_documents.v1.json";
import scenario4 from "../../../content/scenarios/administration.tax_question.v1.json";
import scenario5 from "../../../content/scenarios/career.common_interview_questions.v1.json";
import scenario6 from "../../../content/scenarios/career.interview_introduction.v1.json";
import scenario7 from "../../../content/scenarios/career.performance_development.v1.json";
import scenario8 from "../../../content/scenarios/career.salary_conditions.v1.json";
import scenario9 from "../../../content/scenarios/career.work_experience.v1.json";
import scenario10 from "../../../content/scenarios/daily_life.appointment_by_phone.v1.json";
import scenario11 from "../../../content/scenarios/daily_life.ordering_food.v1.json";
import scenario12 from "../../../content/scenarios/daily_life.parcel_problem.v1.json";
import scenario13 from "../../../content/scenarios/daily_life.shop_help.v1.json";
import scenario14 from "../../../content/scenarios/daily_life.small_talk_strangers.v1.json";
import scenario15 from "../../../content/scenarios/family_children.call_in_sick.v1.json";
import scenario16 from "../../../content/scenarios/family_children.development_performance.v1.json";
import scenario17 from "../../../content/scenarios/family_children.other_parents.v1.json";
import scenario18 from "../../../content/scenarios/family_children.parent_teacher_meeting.v1.json";
import scenario19 from "../../../content/scenarios/family_children.school_staff.v1.json";
import scenario20 from "../../../content/scenarios/healthcare.describe_symptoms.v1.json";
import scenario21 from "../../../content/scenarios/healthcare.doctor_appointment.v1.json";
import scenario22 from "../../../content/scenarios/healthcare.family_member_doctor.v1.json";
import scenario23 from "../../../content/scenarios/healthcare.pharmacy_medicine.v1.json";
import scenario24 from "../../../content/scenarios/healthcare.understand_advice.v1.json";
import scenario25 from "../../../content/scenarios/housing.property_management.v1.json";
import scenario26 from "../../../content/scenarios/housing.rent_and_utilities.v1.json";
import scenario27 from "../../../content/scenarios/housing.report_repair.v1.json";
import scenario28 from "../../../content/scenarios/housing.talking_to_landlord.v1.json";
import scenario29 from "../../../content/scenarios/housing.viewing_apartment.v1.json";
import scenario30 from "../../../content/scenarios/social_life.first_meeting.v1.json";
import scenario31 from "../../../content/scenarios/social_life.invitations.v1.json";
import scenario32 from "../../../content/scenarios/social_life.join_group.v1.json";
import scenario33 from "../../../content/scenarios/social_life.keep_talking.v1.json";
import scenario34 from "../../../content/scenarios/social_life.weekend_talk.v1.json";
import scenario35 from "../../../content/scenarios/workplace.ask_clarification.v1.json";
import scenario36 from "../../../content/scenarios/workplace.colleague_small_talk.v1.json";
import scenario37 from "../../../content/scenarios/workplace.disagree_politely.v1.json";
import scenario38 from "../../../content/scenarios/workplace.express_opinion.v1.json";
import scenario39 from "../../../content/scenarios/workplace.team_update.v1.json";

export interface ScenarioBriefing {
  scenarioKey: string;
  titleDe: string;
  learnerRole: string;
  tutorRole: string;
  setting: string;
  objectives: Array<{
    description: string;
    localizedText?: Record<string, string>;
  }>;
  completionConditions: {
    minMeaningfulSpokenTurns: number;
    maxDurationSeconds: number;
  };
}
export const scenarioBriefings: Record<string, ScenarioBriefing> =
  Object.fromEntries(
    [
      scenario0,
      scenario1,
      scenario2,
      scenario3,
      scenario4,
      scenario5,
      scenario6,
      scenario7,
      scenario8,
      scenario9,
      scenario10,
      scenario11,
      scenario12,
      scenario13,
      scenario14,
      scenario15,
      scenario16,
      scenario17,
      scenario18,
      scenario19,
      scenario20,
      scenario21,
      scenario22,
      scenario23,
      scenario24,
      scenario25,
      scenario26,
      scenario27,
      scenario28,
      scenario29,
      scenario30,
      scenario31,
      scenario32,
      scenario33,
      scenario34,
      scenario35,
      scenario36,
      scenario37,
      scenario38,
      scenario39,
    ].map((scenario) => [scenario.scenarioKey, scenario]),
  );
